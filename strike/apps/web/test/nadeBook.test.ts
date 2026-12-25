import { describe, expect, it } from 'vitest';
import { getMap, NADE_NAME_MAX, type NadePlan } from '@strike/shared';
import { BOOK_MAX, NadeBook } from '../src/nadeBook';

const store = (init?: string) => {
  let v = init ?? null;
  return { getItem: () => v, setItem: (_: string, x: string) => void (v = x), get value() { return v; } };
};
const plan = (over: Partial<NadePlan> = {}): NadePlan => {
  const { pos } = getMap('dustfront').spawns[1][0];
  return { name: 'Rauch A', kind: 'smoke', lob: false, stance: 2, from: { ...pos }, yaw: 1.25, pitch: 0.4, land: { ...pos, x: pos.x + 5 }, ...over };
};

describe('Eigene Wurfstellen', () => {
  it('bleiben je Map gespeichert, lassen sich umbenennen und löschen; freie Nummern werden wieder vergeben', () => {
    const s = store();
    const b = new NadeBook(s);
    expect(b.add('dustfront', plan())).toMatchObject({ id: 'E1', name: 'Rauch A', site: '', stance: 2 });
    expect(b.add('dustfront', plan({ name: '', kind: 'fire' }))!.name).toBeTruthy(); // heißt dann nach dem Ziel
    expect(b.add('neon', plan({ from: getMap('neon').spawns[1][0].pos, land: getMap('neon').spawns[1][0].pos }))!.id).toBe('E1');
    b.rename('dustfront', 'E1', '  Neuer Name  ');
    b.rename('dustfront', 'E2', '   '); // leer gilt nicht
    // nach dem Neuladen
    const c = new NadeBook(s);
    expect(c.list('dustfront').map((o) => o.id)).toEqual(['E1', 'E2']);
    expect(c.list('dustfront')[0]).toMatchObject({ name: 'Neuer Name', yaw: 1.25, pitch: 0.4, from: plan().from });
    expect(c.list('dustfront')[1].name).toBe(b.list('dustfront')[1].name);
    c.remove('dustfront', 'E1');
    expect(c.add('dustfront', plan())!.id).toBe('E1');
    // Speichern auf einer Map lässt die anderen unberührt, auch wenn sie noch niemand geöffnet hat
    expect(new NadeBook(s).list('neon')).toHaveLength(1);
  });

  it('beschädigter oder manipulierter Speicher macht nichts kaputt', () => {
    for (const raw of ['kein json', '7', '{"maps":[]}', '{"maps":{"dustfront":"x"}}', '{"maps":null}']) expect(new NadeBook(store(raw)).list('dustfront')).toEqual([]);
    const good = { ...plan(), id: 'E1' };
    const list = [good, good, { ...good, id: '<b>' }, { ...good, id: 'E2', kind: 'awm' }, { ...good, id: 'E3', from: { x: 1e9, y: 0, z: 0 } }, null, { ...good, id: 'E4', name: 'x'.repeat(99) }];
    const got = new NadeBook(store(JSON.stringify({ maps: { dustfront: list, gibtsnicht: [good] } }))).list('dustfront');
    expect(got.map((o) => o.id)).toEqual(['E1', 'E4']);
    expect(got[1].name).toHaveLength(NADE_NAME_MAX);
    expect(new NadeBook(null).add('dustfront', plan())!.id).toBe('E1'); // Speicher gesperrt: gilt bis zum Neuladen
  });

  it('nimmt höchstens so viele an, wie das Menü zeigt', () => {
    const b = new NadeBook(store());
    for (let i = 0; i < BOOK_MAX; i++) expect(b.add('dustfront', plan())).toBeTruthy();
    expect(b.add('dustfront', plan())).toBeNull();
  });
});
