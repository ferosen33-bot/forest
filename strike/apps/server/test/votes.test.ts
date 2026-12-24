/** Abstimmungsregeln (rein rechnend) */
import { describe, expect, it } from 'vitest';
import { castVote, needed, openVote, voteBlocked, voteResult, voteView, VOTE_MS, type Voter } from '../src/votes';

const team = (n: number, group?: string): Voter[] => Array.from({ length: n }, (_, i) => ({ pid: i + 1, group }));
const by = { pid: 1, name: 'Anna' };
const bad = { pid: 9, name: 'Stör' };

describe('Rauswurf', () => {
  it('Ranked: alle übrigen; Unranked: Mehrheit, aber nie weniger als zwei Stimmen', () => {
    const need = (n: number, ranked: boolean) => needed({ kind: 'kick', ranked, voters: team(n) });
    expect([4, 3, 2].map((n) => need(n, true))).toEqual([4, 3, 2]);
    expect([4, 3, 2, 9].map((n) => need(n, false))).toEqual([3, 2, 2, 5]);
    expect(voteBlocked('kick', false, team(1), bad)).toMatch(/zu wenige/);
    expect(voteBlocked('kick', true, team(2), bad)).toBeNull();
    expect(voteBlocked('kick', true, team(3))).toMatch(/nicht/);
  });
  it('eine Gruppe allein wirft keinen Fremden raus; das eigene Mitglied schon', () => {
    expect(voteBlocked('kick', true, team(4, 'g'), bad)).toMatch(/Gruppe allein/);
    expect(voteBlocked('kick', true, team(4, 'g'), { ...bad, group: 'g' })).toBeNull();
    // Unranked, drei Freunde und ein Fremder: Die Mehrheit der Freunde genügt nicht, erst die fremde Stimme zählt
    const v = openVote('kick', by, false, [...team(3, 'g'), { pid: 4 }], 0, bad);
    castVote(v, 2, true);
    castVote(v, 3, true);
    expect(voteResult(v, 1000)).toBeNull();
    castVote(v, 4, true);
    expect(voteResult(v, 1000)).toBe('passed');
  });
  it('der Betroffene sieht die Abstimmung, stimmt aber nicht mit', () => {
    const v = openVote('kick', by, true, team(3), 0, bad);
    expect(castVote(v, 9, false)).toBe(false);
    expect(voteView(v, 9, 5000)).toEqual({ kind: 'kick', by: 'Anna', target: 'Stör', yes: 1, no: 0, need: 3, left: 15, can: false });
    expect(voteView(v, 2, 5000).can).toBe(true);
    castVote(v, 2, true);
    expect(castVote(v, 2, false)).toBe(false); // nur eine Stimme je Spieler
    expect(voteView(v, 2, 5000).can).toBe(false);
  });
});

describe('Aufgeben und Auszeit', () => {
  it('Aufgeben nur einstimmig: ein Nein beendet sie sofort', () => {
    const v = openVote('surrender', by, true, team(5), 0);
    for (const p of [2, 3, 4]) castVote(v, p, true);
    expect(voteResult(v, 1000)).toBeNull();
    castVote(v, 5, false);
    expect(voteResult(v, 1000)).toBe('failed');
  });
  it('Auszeit: Mehrheit; Zeitablauf lehnt ab; allein sofort angenommen', () => {
    const v = openVote('timeout', by, true, team(5), 0);
    castVote(v, 2, true);
    expect(voteResult(v, VOTE_MS - 1)).toBeNull();
    expect(voteResult(v, VOTE_MS)).toBe('failed');
    castVote(v, 3, true);
    expect(voteResult(v, 1000)).toBe('passed');
    expect(voteResult(openVote('timeout', by, true, team(1), 0), 0)).toBe('passed');
  });
  it('wer geht, zählt nicht mehr mit; ohne Stimmberechtigte ist nichts angenommen', () => {
    const v = openVote('surrender', by, true, team(3), 0);
    castVote(v, 2, true);
    v.voters = v.voters.filter((x) => x.pid !== 3);
    expect(voteResult(v, 1000)).toBe('passed');
    v.voters = [];
    expect(voteResult(v, 1000)).toBe('failed');
  });
});
