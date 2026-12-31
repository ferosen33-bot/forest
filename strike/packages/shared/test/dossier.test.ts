import { describe, expect, it } from 'vitest';
import {
  badgeOf, CARDS, cardFor, CAST, chapterOf, dropJob, emptyCareer, emptyDossier, fileTally, getMap, GOAL_MODES, goalText, GUN_STAGES, JOB_MAX, LEVEL_PAINTS, MAPS, MASTER_PAINT, newStats, ownedSkins, personOf, readBadge, readDossier,
  REWARD_BY_ID, rungOf, settleDossier, SKIN_BY_ID, takeJob, titleFor, TITLES_ALL, unlocked, WEAPON_BY_ID, WEAPONS, wearCard, wearTitle, withDossier, xpAt, xpLines, xpStep, type FileTally, type MatchResult,
} from '../src';

const game = (o: Partial<FileTally> = {}): FileTally => ({ mode: 'casual', map: 'neon', won: true, secs: 1500, kills: 18, hs: 6, assists: 4, damage: 2400, mvps: 3, guns: { ak: 14, p9: 4 }, waves: 0, value: 0, seat: false, ...o });
const sum = (t: FileTally) => xpLines(t).reduce((n, l) => n + l[1], 0);

describe('Leute von SIGNAL BAY', () => {
  it('jede Figur ist genau eine Person, jede hat vier Kapitel, eine eigene Farbe, Lackierung und einen Ort', () => {
    expect(CAST).toHaveLength(12);
    expect(new Set(CAST.map((p) => `${p.side}${p.look}`)).size).toBe(12);
    for (const k of ['id', 'name', 'color', 'at', 'paint', 'title'] as const) expect(new Set(CAST.map((p) => p[k])).size).toBe(12);
    for (const p of CAST) {
      expect(personOf(p.side, p.look)).toBe(p);
      expect(SKIN_BY_ID[p.paint]).toBeDefined();
      expect(REWARD_BY_ID[p.paint]).toMatchObject({ stat: 'bond', who: p.id });
    }
    // Gleich zu Anfang gibt es genug zu tun
    expect(CAST.filter((p) => p.from === 1).length).toBeGreaterThanOrEqual(JOB_MAX);
  });
  it('jeder Auftrag ist erfüllbar: Karte, Modus und Waffe gibt es, die Karte passt zum Modus, der Text ist vollständig', () => {
    for (const p of CAST)
      for (const c of p.chapters) {
        const g = c.goal;
        if (g.map) expect(MAPS.find((m) => m.id === g.map![0])?.name).toBe(g.map[1]);
        if (g.map && g.mode) expect(GOAL_MODES[g.mode].modes.some((m) => m === MAPS.find((x) => x.id === g.map![0])!.mode)).toBe(true);
        if (g.gun) expect(WEAPONS.some((w) => w.id === g.gun || w.category === g.gun)).toBe(true);
        if (g.what === 'value' || g.what === 'seats') expect(g.mode).toBe('curfew');
        if (g.what === 'waves') expect(g.mode).toBe('shift');
        expect(goalText(g)).not.toMatch(/undefined|NaN|\s\s/);
        for (const s of [c.title, c.ask, c.done]) expect(s.length).toBeGreaterThan(3);
      }
    expect(goalText({ what: 'kills', n: 20, once: true })).toBe('In einem Match: 20 Abschüsse');
    expect(goalText({ what: 'damage', n: 25000 })).toBe('25.000 Schaden');
    expect(goalText({ what: 'kills', n: 30, gun: 'marksman' })).toBe('30 Abschüsse mit Lancer DMR');
    expect(goalText({ what: 'wins', n: 1, mode: 'shift' })).toBe('1 Sieg in der LETZTEN SCHICHT');
  });
});

describe('Akte', () => {
  it('Stufen: ein gewöhnliches Match bringt am Anfang ein bis zwei Stufen, später braucht es mehrere', () => {
    expect(rungOf(0)).toEqual({ level: 1, at: 0, of: xpStep(1) });
    for (const l of [2, 10, 35, 60]) {
      expect(rungOf(xpAt(l)).level).toBe(l);
      expect(rungOf(xpAt(l) - 1).level).toBe(l - 1);
    }
    const x = sum(game());
    expect(rungOf(x).level).toBeGreaterThanOrEqual(2);
    expect(rungOf(x).level).toBeLessThanOrEqual(3);
    expect(xpStep(50) / x).toBeGreaterThan(2);
    expect(xpStep(50) / x).toBeLessThan(5);
  });
  it('kein Modus lohnt sich so viel mehr, dass man die anderen meiden müsste', () => {
    const per = (t: FileTally) => sum(t) / (t.secs / 60);
    const five = per(game({ secs: 1800, kills: 20 })),
      shift = per(game({ mode: 'shift', secs: 1200, kills: 220, hs: 40, mvps: 0, waves: 10, guns: {} })),
      night = per(game({ mode: 'curfew', secs: 900, kills: 6, hs: 2, mvps: 0, value: 6000, seat: true })),
      frag = per(game({ mode: 'deathmatch', secs: 600, kills: 22, mvps: 1 }));
    for (const v of [shift, night, frag]) {
      expect(v / five).toBeGreaterThan(0.6);
      expect(v / five).toBeLessThan(2.6);
    }
  });
  it('ein kurzer Besuch zählt nicht', () => {
    const d = takeJob(emptyDossier(), 'antenne');
    const r = settleDossier(d, game({ secs: 20 }));
    expect(r.dossier).toBe(d);
    expect(r.report.lines).toEqual([]);
  });
  it('Aufträge: höchstens drei, nur von Leuten, die man kennt; erledigt gibt es Lohn und das nächste Kapitel', () => {
    let d = emptyDossier();
    expect(takeJob(d, 'rune')).toBe(d);
    expect(takeJob(d, '__proto__')).toBe(d);
    for (const w of ['antenne', 'polar', 'amboss', 'wespe']) d = takeJob(d, w);
    expect(Object.keys(d.jobs)).toEqual(['antenne', 'polar', 'amboss']);
    const a = settleDossier(d, game());
    expect(a.report.jobs).toEqual([
      { who: 'antenne', ch: 0, from: 0, to: 1, done: false },
      { who: 'polar', ch: 0, from: 0, to: 1, done: false },
      { who: 'amboss', ch: 0, from: 0, to: 14, done: false },
    ]);
    const b = settleDossier(a.dossier, game());
    expect(b.report.jobs.filter((j) => j.done).map((j) => j.who)).toEqual(['antenne', 'amboss']);
    expect(b.dossier.bonds).toEqual({ antenne: 1, amboss: 1 });
    expect(Object.keys(b.dossier.jobs)).toEqual(['polar']);
    expect(b.report.after - b.report.before).toBe(sum(game()) + 500);
    expect(b.report.tokens).toBeGreaterThanOrEqual(2);
    expect(chapterOf(b.dossier, 'antenne')!.title).toBe('Störsender');
    expect(dropJob(b.dossier, 'polar').jobs).toEqual({});
    // Der Ausgangsstand bleibt unberührt
    expect(d.jobs.antenne).toBe(0);
  });
  it('„in einem Match“ zählt den besten Versuch, Karte, Modus und Waffengattung müssen stimmen', () => {
    const at = (who: string, ch: number) => ({ ...emptyDossier(), xp: xpAt(20), bonds: { [who]: ch }, jobs: { [who]: 0 } });
    let d = settleDossier(at('wespe', 2), game({ kills: 12 })).dossier;
    d = settleDossier(d, game({ kills: 9 })).dossier;
    expect(d.jobs.wespe).toBe(12);
    expect(settleDossier(d, game({ kills: 20 })).dossier.bonds.wespe).toBe(3);
    expect(settleDossier(at('antenne', 1), game({ map: 'dustfront' })).report.jobs).toEqual([]);
    expect(settleDossier(at('hydrant', 0), game()).report.jobs).toEqual([]);
    expect(settleDossier(at('hydrant', 0), game({ mode: 'zombie', map: 'ze_outbreak' })).dossier.jobs.hydrant).toBe(1);
    expect(settleDossier(at('elster', 2), game()).dossier.jobs.elster).toBe(4);
    expect(settleDossier(at('uhu', 0), game()).report.jobs).toEqual([]);
  });
  it('Waffenstufen: Horden zählen zu einem Drittel, jede Stufe gibt eine Kistenmarke, die letzte den Meisterschliff nur für diese Waffe', () => {
    expect(settleDossier(emptyDossier(), game({ mode: 'shift', guns: { ak: 30, p9: 2, claws: 9 } })).dossier.guns).toEqual({ ak: 10 });
    const near = { ...emptyDossier(), xp: xpAt(10), guns: { ak: GUN_STAGES[4].need - 5 } };
    const r = settleDossier(near, game({ guns: { ak: 5 }, secs: 60, won: false, kills: 5, hs: 0, assists: 0, mvps: 0 }));
    expect(r.report.guns).toEqual([{ id: 'ak', from: 695, to: 700 }]);
    expect(r.report.tokens).toBe(1);
    const c = withDossier(emptyCareer(), r.dossier);
    expect(ownedSkins({ ak: MASTER_PAINT, m4: MASTER_PAINT }, c)).toEqual({ ak: MASTER_PAINT });
  });
  it('Stufen und zu Ende erzählte Personen schalten Lackierung, Titel und Karte frei', () => {
    const [need, paint] = LEVEL_PAINTS[0];
    expect(unlocked(paint, withDossier(emptyCareer(), { ...emptyDossier(), xp: xpAt(need) - 1 }))).toBe(false);
    expect(unlocked(paint, withDossier(emptyCareer(), { ...emptyDossier(), xp: xpAt(need) }))).toBe(true);
    const d = { ...emptyDossier(), bonds: { polar: 4, uhu: 3 } },
      c = withDossier(emptyCareer(), d);
    expect([unlocked('s_polar', c), unlocked('s_uhu', c)]).toEqual([true, false]);
    expect(chapterOf(d, 'polar')).toBeNull();
    expect(takeJob(d, 'polar')).toBe(d);
    expect(titleFor(wearTitle(d, 't_polar')).name).toBe('Stammgast');
    expect(wearTitle(d, 't_uhu')).toBe(d);
    expect(cardFor(wearCard(d, 'c_polar')).id).toBe('c_polar');
    expect(titleFor(emptyDossier()).id).toBe('t1');
    expect(new Set([...TITLES_ALL, ...CARDS].map((x) => x.id)).size).toBe(TITLES_ALL.length + CARDS.length);
  });
  it('Gespeichertes wird geprüft: Unbekanntes, Negatives und Unmögliches fällt weg', () => {
    expect(readDossier(null)).toEqual(emptyDossier());
    expect(readDossier('x')).toEqual(emptyDossier());
    const d = readDossier({ xp: 900.7, guns: { ak: 5, laser: 9, p9: -1, __proto__: { x: 1 } }, bonds: { polar: 99, niemand: 1 }, jobs: { polar: 1, uhu: 500, antenne: 1, amboss: 2, wespe: 3 }, title: 'constructor', card: 'c7' });
    expect(d).toEqual({ v: 1, xp: 900, guns: { ak: 5 }, bonds: { polar: 4 }, jobs: { uhu: 9, antenne: 1, amboss: 2 }, title: '', card: 'c7' });
    expect(readDossier(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });
  it('Abschüsse mit einer ausgemusterten Waffe zählen bei ihrer Nachfolgerin weiter', () => {
    expect(readDossier({ guns: { magnum: 40 } }).guns).toEqual({ harrier: 40 });
    expect(readDossier({ guns: { harrier: 2, magnum: 40 } }).guns).toEqual({ harrier: 42 });
  });
  it('Plakette: was ein Mitspieler meldet, passt zu seiner Stufe', () => {
    expect(badgeOf({ ...emptyDossier(), xp: xpAt(12) })).toEqual({ lv: 12, ti: 't12', ca: 'c10' });
    expect(readBadge({ lv: 3, ti: 't100', ca: 'c100' })).toEqual({ lv: 3, ti: 't1', ca: 'c1' });
    for (const x of [null, 5, {}, { lv: 0 }, { lv: 1.5 }, { lv: 5000 }]) expect(readBadge(x)).toBeUndefined();
    expect(readBadge({ lv: 9, ti: 'constructor', ca: 4 })).toEqual({ lv: 9, ti: 't1', ca: 'c1' });
  });
  it('liest ein Matchergebnis: Bots, Training und Abbrecher zählen nicht, Wellen und Beute kommen aus dem Modus', () => {
    const row = { id: 1, name: 'x', team: 1 as const, bot: false, kills: 3, deaths: 1, assists: 0, hs: 1, shots: 9, hits: 4, damage: 210.4, mvps: 0, abandoned: false, guns: { ak: 40 } };
    const r: MatchResult = { matchId: 'm', mode: 'casual', ranked: false, mapId: 'neon', winner: 1, score: [5, 3], rounds: 8, durationSec: 600, players: [row, { ...row, id: 2, bot: true }, { ...row, id: 3, abandoned: true }] };
    expect(fileTally(r, 1)).toMatchObject({ won: true, kills: 3, damage: 210, waves: 0, seat: false });
    expect([fileTally(r, 2), fileTally(r, 3), fileTally(r, 9), fileTally({ ...r, mode: 'practice' }, 1)]).toEqual([null, null, null, null]);
    const shift: MatchResult = { ...r, mode: 'shift', mapId: 'blacktide', shift: { win: false, wave: 6, tier: 0, time: 500, crew: [], bosses: 1, storms: 0, tasks: 0 } };
    expect(fileTally(shift, 1)).toMatchObject({ waves: 5, kills: 40 });
    const night: MatchResult = { ...r, mode: 'curfew', curfew: { win: 2, night: 0, squads: [[0, 0, 0], [0, 0, 0], [0, 0, 1], [0, 0, 0]], players: [[1, 2, 4200, 0, 1, []]] } };
    expect(fileTally(night, 1)).toMatchObject({ won: true, value: 4200, seat: true });
    expect(fileTally({ ...night, curfew: { ...night.curfew!, players: [[1, 2, 4200, 0, 0, []]] } }, 1)).toMatchObject({ value: 0, seat: false });
  });
  it('die Simulation zählt Abschüsse je Waffe', () => {
    expect(newStats().guns).toEqual({});
    expect(newStats().guns).not.toBe(newStats().guns);
    expect(WEAPON_BY_ID.ak).toBeDefined();
  });
});

describe('Personen auf der Insel', () => {
  it('jede steht an einer Station, die es gibt', () => {
    const ids = new Set(getMap('hub').hub!.stations.map((s) => s.id));
    for (const p of CAST) expect(ids.has(p.at), `${p.name} bei ${p.at}; Stationen: ${[...ids].join(' ')}`).toBe(true);
  });
});
