import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { hullHeight } from '@strike/shared';
vi.mock('../src/game/render/weaponModels', async (orig) => ({ ...(await orig<object>()), buildWeaponModel: () => new THREE.Group() }));
import type { Blow } from '../src/game/render/ragdoll';
import type { CharKind } from '../src/game/render/characters';
import { figure, loadFigures } from './figure';

beforeAll(loadFigures, 30000);
// Stürze sind im Spiel zufällig, hier fest wiederholbar
beforeEach(() => {
  let n = 7;
  vi.spyOn(Math, 'random').mockImplementation(() => (n = (n * 16807) % 2147483647) / 2147483647);
});

const BONES = ['Head', 'spine_03', 'pelvis', 'hand_l', 'hand_r', 'calf_l', 'calf_r', 'foot_l', 'foot_r'];
const LINKS = [['upperarm_l', 'lowerarm_l'], ['lowerarm_l', 'hand_l'], ['thigh_l', 'calf_l'], ['calf_l', 'foot_l'], ['thigh_r', 'calf_r'], ['calf_r', 'foot_r'], ['neck_01', 'Head']];
/** Richtung, in die der Schuss fliegt: `from` 0 = von vorn getroffen (Blick nach −z) */
const blow = (part: Blow['part'], from = 0, power = 1): Blow => ({ part, power, dir: new THREE.Vector3(Math.sin(from), 0, Math.cos(from)) });

function kill(b: Blow | null, over = {}, kind: CharKind = 'aegis', scale = 1) {
  const f = figure(kind === 'aegis' ? 'ak' : 'claws', over, kind, scale);
  f.c.blowOf = () => b;
  const len = LINKS.map(([p, q]) => f.at(p).distanceTo(f.at(q)));
  f.s.alive = false;
  return { ...f, len };
}

describe('Sturz einer Figur', () => {
  const cases: [string, Blow | null, object][] = [];
  for (const part of ['head', 'chest', 'stomach', 'legs', 'blast'] as const) for (const from of [0, Math.PI / 2, Math.PI]) cases.push([`${part} ${Math.round((from * 180) / Math.PI)}°`, blow(part, from), {}]);
  cases.push(['ohne Treffer', null, {}], ['geduckt', blow('chest'), { duck: 1 }], ['im Laufen', blow('head'), { vz: -6 }]);

  it.each(cases)('%s: Knochen bleiben heil, nichts im Boden, liegt am Ende still', (_n, b, over) => {
    const f = kill(b, over);
    let low = 9,
      feet = 0,
      t = 0;
    f.run(7, () => {
      t += 1 / 60;
      for (const n of BONES) low = Math.min(low, f.at(n).y);
      if (t > 0.6) feet = Math.max(feet, f.at('foot_l').y, f.at('foot_r').y);
    });
    LINKS.forEach(([p, q], i) => expect(f.at(p).distanceTo(f.at(q))).toBeCloseTo(f.len[i], 3));
    expect(low).toBeGreaterThan(-0.05);
    expect(feet).toBeLessThan(1.05); // kein Handstand
    expect(f.at('Head').y).toBeLessThan(0.45);
    expect(f.at('pelvis').y).toBeLessThan(0.4);
    const before = BONES.map((n) => f.at(n));
    f.run(1);
    BONES.forEach((n, i) => expect(f.at(n).distanceTo(before[i])).toBeLessThan(1e-3));
  });

  it('fällt je nach Treffer anders', () => {
    const end = (b: Blow) => {
      const f = kill(b);
      f.run(1);
      return { head: f.at('Head'), hips: f.at('pelvis') };
    };
    const front = end(blow('head', 0, 1.4)),
      back = end(blow('chest', Math.PI, 1.4)),
      belly = end(blow('stomach'));
    expect(front.head.z).toBeGreaterThan(front.hips.z + 0.2); // Treffer von vorn: auf den Rücken
    expect(back.head.z).toBeLessThan(back.hips.z - 0.2); // von hinten: nach vorn
    expect(belly.head.z).toBeLessThan(belly.hips.z); // Bauch: klappt nach vorn zusammen
  });

  it('gleicher Treffer sieht nicht jedes Mal gleich aus', () => {
    const [a, b] = [0, 1].map(() => {
      const f = kill(blow('chest'));
      f.run(1);
      return f.at('hand_l');
    });
    expect(a.distanceTo(b)).toBeGreaterThan(0.03);
  });

  it('Zombies in jeder Größe bleiben auf dem Boden', () => {
    for (const [kind, scale] of [['zombie', 0.9], ['zombie_heavy', 1.25], ['mother', 1.15]] as const) {
      const f = kill(blow('chest'), { vz: -3 }, kind, scale);
      let low = 9;
      f.run(5, () => BONES.forEach((n) => (low = Math.min(low, f.at(n).y))));
      expect(low).toBeGreaterThan(-0.06 * scale);
      expect(f.at('Head').y).toBeLessThan(0.5 * scale);
    }
  });

  it('steht in der nächsten Runde sauber wieder auf', () => {
    const fresh = figure('ak');
    const f = kill(blow('blast'));
    f.run(2);
    f.s.alive = true;
    f.run(1.5);
    fresh.run(3.5);
    for (const n of ['Head', 'pelvis', 'foot_l', 'foot_r', 'hand_r']) expect(f.at(n).distanceTo(fresh.at(n))).toBeLessThan(0.06);
  });
});

describe('Kopf der Figur liegt in der Trefferzone des Servers', () => {
  // hitbox.ts: Kopfkugel 14 cm unter Oberkante der Hülle, mittig über den Füßen
  const off = (f: ReturnType<typeof figure>) => {
    const p = f.bone('Head').localToWorld(new THREE.Vector3(0, 0.1, 0));
    return Math.hypot(p.x - f.s.x, p.y - f.s.y - (hullHeight(f.s.duck) / hullHeight(0)) * 1.66, p.z - f.s.z);
  };
  it.each([['stehen', {}, 0.05], ['gehen', { vz: -1.5 }, 0.06], ['rennen', { vz: -6 }, 0.09], ['seitwärts', { vx: 6 }, 0.09], ['rückwärts', { vz: 6 }, 0.09], ['ducken', { duck: 1 }, 0.06], ['geduckt gehen', { duck: 1, vz: -2 }, 0.1]] as const)('%s', (_n, over, max) => {
    const f = figure('ak', over as object);
    let m = 0;
    f.run(2, () => (m = Math.max(m, off(f))));
    expect(m).toBeLessThan(max);
  });
  it('Anlaufen, Abbremsen, Landung und Dauerfeuer', () => {
    const f = figure('ak');
    let m = 0;
    const see = () => (m = Math.max(m, off(f)));
    f.run(0.5, () => ((f.s.vz = Math.max(-6, f.s.vz - 0.7)), see()));
    f.run(0.5, () => ((f.s.vz = Math.min(0, f.s.vz + 0.7)), see()));
    let k = 0;
    f.run(1, () => (k++ % 6 || f.c.shot(), see()));
    expect(m).toBeLessThan(0.17);
  });
});

describe('Schuss', () => {
  it('Rückstoß bewegt die Schulter je nach Waffe verschieden stark und klingt ab', () => {
    const kick = (id: string) => {
      const f = figure(id);
      const rest = f.yaw('spine_03');
      let m = 0;
      f.c.shot();
      f.run(0.12, () => (m = Math.max(m, Math.abs(f.yaw('spine_03') - rest))));
      f.run(0.6);
      expect(Math.abs(f.yaw('spine_03') - rest)).toBeLessThan(0.02);
      return m;
    };
    const [smg, rifle, sniper] = ['wasp', 'ak', 'awm'].map(kick);
    expect(smg).toBeGreaterThan(0.01);
    expect(rifle).toBeGreaterThan(smg * 1.2);
    expect(sniper).toBeGreaterThan(rifle * 1.5);
  });
  it('Zeigefinger zieht durch', () => {
    const f = figure('ak');
    const q = () => f.bone('index_02_r').quaternion.clone();
    const rest = q();
    let m = 0;
    f.c.shot();
    f.run(0.1, () => (m = Math.max(m, q().angleTo(rest))));
    expect(m).toBeGreaterThan(0.1);
  });
});
