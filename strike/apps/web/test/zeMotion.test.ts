import { describe, expect, it } from 'vitest';
import { CollisionWorld, MAPS, getMap, pathAt, zePart, type ZeEvent } from '@strike/shared';
import { drop, fairLight, heliFrom, heliPose, spinAngle, squallAt, timeAt, toss } from '../src/game/render/zeMotion';

const events = (kind: ZeEvent['kind']) => MAPS.flatMap((m) => (getMap(m.id).ze?.events ?? []).filter((e) => e.kind === kind).map((e) => ({ map: getMap(m.id), e })));

describe('Bewegungen der Ereignisse auf der Flucht', () => {
  it('Karussell und Riesenrad laufen ohne Ruck an', () => {
    expect(spinAngle(-5, 1, 0.5, 4)).toBe(0);
    let last = 0,
      v = 0;
    for (let t = 0; t < 12; t += 1 / 60) {
      const a = spinAngle(t, 1.2, 0.5, 4);
      const now = (a - last) * 60;
      expect(now).toBeGreaterThanOrEqual(v - 1e-6);
      expect(now - v).toBeLessThan(0.02);
      last = a;
      v = now;
    }
    expect(v).toBeCloseTo(1.2, 5);
  });

  it('Rummel-Lampen: vorher fast aus, danach dauerhaft hell', () => {
    const ev = events('fair')[0].e;
    expect(fairLight(ev, -1)).toBeLessThan(0.2);
    for (let t = ev.lead; t < ev.lead + 20; t += 0.1) expect(fairLight(ev, t)).toBeGreaterThan(1);
  });

  it('Hubschrauber: kommt von weit außerhalb, setzt zur Wirkung genau auf dem Platz auf und bleibt stehen', () => {
    const list = events('heli');
    expect(list.map((x) => x.map.id).sort()).toEqual(['ze_outbreak', 'ze_whiteout']);
    for (const { map, e } of list) {
      const d = heliFrom(e, map.bounds);
      const at = (t: number) => heliPose(e, t, d.x, d.z);
      expect(Math.hypot(at(0).x - e.at.x, at(0).z - e.at.z), map.id).toBeGreaterThan(100);
      for (const t of [e.lead, e.lead + 60]) {
        expect(at(t).x).toBeCloseTo(e.at.x, 5);
        expect(at(t).y).toBeCloseTo(e.at.y, 5);
        expect(at(t).z).toBeCloseTo(e.at.z, 5);
        expect(at(t).pitch).toBe(0);
      }
      let p = at(0);
      for (let t = 1 / 60; t <= e.lead; t += 1 / 60) {
        const q = at(t);
        expect(Math.hypot(q.x - p.x, q.y - p.y, q.z - p.z) * 60, `${map.id} ${t.toFixed(2)}`).toBeLessThan(45); // m/s, keine Sprünge
        p = q;
      }
    }
  });

  it('Hubschrauber fliegt auf dem ganzen Anflug durch freie Luft', () => {
    for (const { map, e } of events('heli')) {
      const w = new CollisionWorld(map);
      const d = heliFrom(e, map.bounds);
      const { min, max } = map.bounds;
      for (let t = 0; t < e.lead; t += 0.1) {
        const p = heliPose(e, t, d.x, d.z);
        if (p.x < min.x || p.x > max.x || p.z < min.z || p.z > max.z) continue;
        expect(w.hullOverlaps(p.x, p.y + 0.5, p.z, 1.6, 2.2), `${map.id} ${t.toFixed(1)} s`).toBe(false);
      }
    }
  });

  it('fallende und geworfene Teile landen genau auf dem Boden und bleiben liegen', () => {
    const f = drop(0, 1, 5);
    expect(drop(1, 1, 5).y).toBe(0);
    expect(drop(f.end, 1, 5).y).toBeCloseTo(5, 6);
    expect(drop(f.end, 1, 5).k).toBeCloseTo(1, 6);
    expect(drop(99, 1, 5).y).toBe(5);
    const T = toss(0, 4, 3).T;
    expect(toss(0, 4, 3).y).toBe(0);
    expect(toss(T, 4, 3).y).toBeCloseTo(-3, 6);
    expect(toss(T + 9, 4, 3).y).toBeCloseTo(-3, 6);
  });

  it('Sturmböe: zieht auf, hält an und legt sich wieder', () => {
    const ev = events('squall')[0].e;
    const end = ev.lead + ev.seconds!;
    expect(squallAt(ev, -1)).toBe(0);
    expect(squallAt(ev, ev.lead)).toBe(1);
    expect(squallAt(ev, end)).toBe(1);
    expect(squallAt(ev, end + 4)).toBe(0);
  });

  it('Kesselwagen: Zeitpunkt zu einem Wegstück passt zur Bahn des Servers', () => {
    const ev = events('runaway')[0].e;
    const { from, to } = ev.path!;
    for (const k of [0, 0.25, 0.7, 1]) expect((pathAt(ev, timeAt(ev, k)).z - from.z) / (to.z - from.z)).toBeCloseTo(k, 6);
    const map = getMap('ze_lasttrain');
    expect(map.dynamics.filter((b) => b.bursts)).toHaveLength(1); // das Tor, das er aufbricht
    expect(map.late?.some((b) => b.part === zePart(ev))).toBe(true); // sein Wrack
  });
});
