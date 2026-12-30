/** Feste Plätze (SPERRSTUNDE, LETZTE SCHICHT): Bots füllen auf, Menschen übernehmen und geben zurück; gemeinsamer Start und nächste Runde. */
import { describe, expect, it } from 'vitest';
import { crewmates, Crowd, CROWD, CurfewMode, emptyCmd, fillSeats, freeSeat, SEATS, ShiftMode, Simulation, type SimPlayer } from '../src';

const curfew = (vis = false) => {
  const sim = new Simulation({ mode: 'curfew', mapId: 'neon', seed: 5, night: 0, visibilityFilter: vis });
  fillSeats(sim);
  return { sim, m: sim.mode as CurfewMode, all: () => [...sim.players.values()] };
};
const shift = () => {
  const sim = new Simulation({ mode: 'shift', mapId: 'blacktide', seed: 5, tier: 0 });
  fillSeats(sim);
  return { sim, m: sim.mode as ShiftMode, all: () => [...sim.players.values()] };
};
const run = (sim: Simulation, seconds: number) => {
  for (let i = 0; i < Math.round(seconds * 64); i++) sim.step();
};
const texts = (sim: Simulation) => sim.takeEvents().flatMap((e) => (e.e === 'msg' ? [e.text] : []));

describe('Feste Plätze', () => {
  it('jede Runde ist von Anfang an voll, die Bots heißen auch so', () => {
    for (const { sim, all } of [curfew(), shift()]) {
      expect(sim.players.size).toBe(SEATS[sim.opts.mode as 'curfew' | 'shift']);
      expect(all().every((p) => p.bot && p.name.startsWith('BOT '))).toBe(true);
      expect(new Set(all().map((p) => p.name)).size).toBe(sim.players.size);
    }
  });

  it('Übernehmen, Abbruch, Rückkehr, Gehen: der Platz bleibt derselbe, Zahl der Plätze auch', () => {
    const { sim, m } = curfew();
    const seat = freeSeat(sim)!;
    const p = sim.sit(seat.id, { name: 'Ada', userId: 'u1' })!;
    expect(p).toMatchObject({ id: seat.id, bot: false, name: 'Ada', userId: 'u1' });
    expect(p.brain).toBeUndefined();
    expect(sim.sit(p.id, { name: 'Zwei' })).toBeNull(); // besetzt
    run(sim, 1);
    p.stats.kills = 3;
    Object.assign(m.stats(p.id), { crates: 2 });
    const at = { ...p.move.pos };

    sim.takeEvents();
    sim.setConnected(p.id, false);
    expect(p.bot).toBe(true);
    expect(p.name).toMatch(/^BOT /);
    expect(p.userId).toBeUndefined();
    expect(p.alive).toBe(true); // kein Tod, keine verlorene Beute
    expect(p.move.pos).toEqual(at);
    expect(texts(sim).join()).toContain('Ada hat die Verbindung verloren');
    // Reserviert: Kein anderer bekommt diesen Platz
    expect(sim.sit(p.id, { name: 'Fremd' })).toBeNull();
    for (let i = 0; i < 11; i++) expect(sim.sit(freeSeat(sim)!.id, { name: `P${i}` })).not.toBeNull();
    expect(freeSeat(sim)).toBeNull();

    sim.setConnected(p.id, true);
    expect(p).toMatchObject({ bot: false, name: 'Ada', userId: 'u1' });
    expect(p.stats.kills).toBe(3);
    expect(m.stats(p.id).crates).toBe(2);

    sim.removePlayer(p.id);
    expect(sim.players.size).toBe(12);
    expect(p.bot && !p.away).toBe(true);
    expect(texts(sim).join()).toContain('Ada ist gegangen');
    const next = sim.sit(p.id, { name: 'Neu' })!;
    expect(next.stats.kills).toBe(0);
    expect(m.stats(p.id).crates).toBe(0);
  });

  it('der Bot spielt weiter, während jemand weg ist; Kommandos von vorher zählen nicht mehr', () => {
    const { sim, m } = curfew();
    const p = sim.sit(freeSeat(sim)!.id, { name: 'Ada' })!;
    run(sim, 1);
    m['stageEnd' as never] = sim.time as never;
    sim.step(); // Vorbereitung vorbei
    const at = { ...p.move.pos };
    run(sim, 3);
    expect(Math.hypot(p.move.pos.x - at.x, p.move.pos.z - at.z)).toBeLessThan(0.5);
    sim.queueCmd(p.id, { ...emptyCmd(900), buttons: 1 });
    sim.setConnected(p.id, false);
    expect(p.queue).toHaveLength(0);
    run(sim, 8);
    expect(Math.hypot(p.move.pos.x - at.x, p.move.pos.z - at.z)).toBeGreaterThan(2);
    sim.setConnected(p.id, true);
    sim.queueCmd(p.id, emptyCmd(1)); // Nummern beginnen nach dem Wiederverbinden neu
    expect(p.queue).toHaveLength(1);
  });

  it('Freunde kommen in einen Trupp, Fremde verteilen sich, private Runden rücken zusammen', () => {
    const squadOf = (sim: Simulation, o: Parameters<typeof freeSeat>[1]) => {
      const p = sim.sit(freeSeat(sim, o)!.id, { name: 'x' })!;
      return p;
    };
    const a = curfew().sim;
    const s1 = squadOf(a, {}),
      s2 = squadOf(a, {}),
      s3 = squadOf(a, {});
    expect(new Set([s1.squad, s2.squad, s3.squad]).size).toBe(3);
    // Dreiergruppe: der eine noch leere Trupp
    const mates: number[] = [];
    const group: SimPlayer[] = [];
    for (let i = 0; i < 3; i++) {
      group.push(squadOf(a, { mates, size: 3 }));
      mates.push(group[i].id);
    }
    expect(new Set(group.map((p) => p.squad)).size).toBe(1);
    expect(group[0].squad).not.toBe(s1.squad);

    const b = curfew().sim;
    const five = Array.from({ length: 5 }, () => squadOf(b, { together: true }).squad);
    expect(five.slice(0, 3)).toEqual([five[0], five[0], five[0]]);
    expect(five[3]).toBe(five[4]);
  });

  it('SCHICHT: vor der ersten Welle frisch, danach mit allem, was der Bot gesammelt hat', () => {
    const { sim, m, all } = shift();
    run(sim, 2);
    const early = sim.sit(freeSeat(sim)!.id, { name: 'Früh' })!;
    expect(m.crew.get(early.id)).toMatchObject({ ready: false, kills: 0 });
    expect(m.crew.get(early.id)!.offer.length).toBe(3);
    expect(early.maxHp).toBe(100);
    m.setReady(early.id);
    for (let i = 0; i < 64 * 90 && m.wave < 1; i++) sim.step();
    expect(m.wave).toBe(1);
    const bot = all().find((p) => p.bot)!;
    const money = bot.money,
      up = JSON.stringify(m.crew.get(bot.id)!.up);
    m.crew.get(bot.id)!.kills = 7;
    const late = sim.sit(bot.id, { name: 'Spät' })!;
    expect(late.money).toBe(money);
    expect(JSON.stringify(m.crew.get(late.id)!.up)).toBe(up);
    expect(m.crew.get(late.id)!.kills).toBe(0);
  });

  it('die Vorbereitung wartet auf ladende Mitspieler', () => {
    for (const { sim, m } of [curfew(), shift()]) {
      const begun = () => (m instanceof CurfewMode ? m.stage > 0 : m.wave > 0);
      sim.sit(freeSeat(sim)!.id, { name: 'Ada' });
      sim.waiting = 1;
      const left = sim.mode.roundInfo(null).timeLeft;
      run(sim, 60);
      expect(begun()).toBe(false);
      expect(sim.mode.roundInfo(null).wait).toBe(1);
      expect(Math.abs(sim.mode.roundInfo(null).timeLeft - left)).toBeLessThan(0.3);
      sim.waiting = 0;
      expect(sim.mode.roundInfo(null).wait).toBeUndefined();
      run(sim, left + 1);
      expect(begun()).toBe(true);
    }
  });
});

describe('SPERRSTUNDE: Was über die Leitung geht', () => {
  it('fremde Trupps nur mit Sicht oder Geräusch, eigene immer – auch wenn einer davon infiziert ist', () => {
    const { sim, m, all } = curfew(true);
    expect(sim.vis).not.toBeNull();
    run(sim, 1);
    m['stageEnd' as never] = sim.time as never;
    sim.step();
    const me = sim.sit(freeSeat(sim)!.id, { name: 'Ada' })!;
    const ids = (p: SimPlayer) => {
      sim.takeEvents();
      const shared = sim.sharedSnapshot();
      return sim.snapshotFor(p.id, shared).pl.map((r) => r[0]);
    };
    // Einstiege liegen weit auseinander: Von den anderen neun ist zu Beginn niemand zu sehen
    for (const p of all()) if (p.bot) sim.sit(p.id, { name: `P${p.id}` });
    const mine = all().filter((p) => p.squad === me.squad),
      others = all().filter((p) => p.squad !== me.squad);
    const seen = ids(me);
    for (const p of mine) expect(seen).toContain(p.id);
    expect(others.filter((p) => seen.includes(p.id)).length).toBeLessThan(others.length / 2);
    const far = others.find((p) => !seen.includes(p.id))!;
    // Ein Schuss in Hörweite verrät ihn dem ganzen Trupp, außer Hörweite nicht
    const d = Math.hypot(far.move.pos.x - me.move.pos.x, far.move.pos.y - me.move.pos.y, far.move.pos.z - me.move.pos.z);
    sim.vis!.noteNoise(far.id, d / 4);
    expect(ids(me)).not.toContain(far.id);
    sim.vis!.noteNoise(far.id, d + 10);
    expect(ids(me)).toContain(far.id);
    expect(ids(mine.find((p) => p !== me)!)).toContain(far.id);

    // Infizierter aus dem eigenen Trupp bleibt sichtbar; zwei Infizierte sehen einander
    const mate = mine.find((p) => p !== me)!;
    mate.team = 2;
    far.team = 2;
    expect(ids(me)).toContain(mate.id);
    expect(ids(mate)).toContain(far.id);
    expect(crewmates(me, mate)).toBe(true);
    expect(crewmates(mate, far)).toBe(false);
  });
});

describe('Gemeinsam beginnen und weiterspielen (Crowd)', () => {
  it('wartet auf den Ersten, auf ladende Spieler und den Rest der Gruppe – aber nicht ewig', () => {
    const c = new Crowd();
    expect(c.waiting(0)).toBe(1); // noch niemand da
    c.join('a', 1000, { id: 'G', size: 3 });
    expect(c.waiting(1000)).toBe(3); // a lädt, zwei fehlen noch
    c.ready('a');
    c.join('b', 2000, { id: 'G', size: 3 });
    expect(c.waiting(2000)).toBe(2);
    c.ready('b');
    expect(c.waiting(3000)).toBe(1);
    expect(c.waiting(1000 + CROWD.group)).toBe(0);
    c.join('d', 30_000);
    expect(c.waiting(30_000)).toBe(1);
    expect(c.waiting(30_000 + CROWD.load)).toBe(0);
    c.leave('d');
    expect(c.waiting(30_001)).toBe(0);
    c.join('e', 1000 + CROWD.cap);
    expect(c.waiting(1001 + CROWD.cap)).toBe(0);
  });

  it('nächste Runde: sofort, wenn alle wollen; sonst nach der Frist ohne die anderen', () => {
    const c = new Crowd();
    for (const k of ['a', 'b', 'c']) c.join(k, 0);
    expect(c.again('a', 5)).toBe(false); // es läuft noch
    expect(c.view(5)).toBeNull();
    c.end(1000);
    expect(c.view(1000)).toEqual({ n: 0, of: 3, left: 0 });
    expect(c.next(60_000)).toBeNull();
    c.again('a', 60_000);
    expect(c.view(60_000)).toEqual({ n: 1, of: 3, left: CROWD.again / 1000 });
    expect(c.next(61_000)).toBeNull();
    c.again('b', 61_000);
    c.leave('c');
    expect(c.next(61_000)).toEqual(['a', 'b']); // c ist weg, alle anderen wollen
    c.join('c', 61_500); // kommt während des Ergebnisses dazu: will spielen
    expect(c.next(61_500)).toEqual(['a', 'b', 'c']);
    c.start(['a', 'b'], 62_000);
    expect(c.isOut('c')).toBe(true);
    expect(c.waiting(62_000)).toBe(2); // beide bauen die Karte neu auf
    c.ready('a');
    c.ready('b');
    expect(c.waiting(62_000)).toBe(0);
  });

  it('für alle spricht, wer am längsten hier ist; kam er mit einer Gruppe, deren Leiter – egal, wer zuerst geladen hatte', () => {
    const c = new Crowd();
    const g = { id: 'g', size: 2 };
    c.join('freund', 0, g);
    expect(c.lead).toBe('freund'); // die Leiterin ist noch nicht da
    c.join('leiterin', 10, { ...g, lead: true });
    c.join('fremd', 20, { id: 'x', size: 2, lead: true });
    expect(c.lead).toBe('leiterin');
    c.leave('leiterin');
    expect(c.lead).toBe('freund');
    // Wer nur zusieht, wählt nicht für die anderen
    c.end(1000);
    c.start(['fremd'], 5000);
    expect(c.lead).toBe('fremd');
  });

  it('wer aussetzt, kann später einsteigen oder macht nach langer Zeit Platz; will niemand, ist Schluss', () => {
    const c = new Crowd();
    c.join('a', 0);
    c.join('b', 0);
    c.end(1000);
    c.again('a', 5000);
    expect(c.next(5000 + CROWD.again)).toEqual(['a']);
    c.start(['a'], 30_000);
    expect(c.again('b', 31_000)).toBe(false);
    expect(c.stale('b', 31_000)).toBe(false);
    expect(c.stale('b', 30_001 + CROWD.out)).toBe(true);
    expect(c.stale('a', 30_001 + CROWD.out)).toBe(false);
    c.back('b', 31_000);
    expect(c.isOut('b')).toBe(false);
    c.end(400_000);
    expect(c.next(400_000 + CROWD.empty)).toBeNull();
    expect(c.next(400_001 + CROWD.empty)).toEqual([]);
  });
});
