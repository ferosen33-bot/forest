import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { WEAPONS, WEAPON_BY_ID, canReload, reloadSeconds, type WeaponDef } from '@strike/shared';
import { loadWeapon } from './weaponFile';

const files: Record<string, THREE.Group> = {};
vi.mock('../src/game/render/weaponModels', () => ({
  buildWeaponModel: (def: WeaponDef) => {
    const g = files[def.id].clone(true);
    g.userData.glb = true;
    return g;
  },
}));
import { CharGun, type GunHands } from '../src/game/render/charGun';
import { LOOSE_MAX, LooseParts } from '../src/game/render/looseParts';

const guns = WEAPONS.filter((w) => canReload(w));
beforeAll(async () => {
  await Promise.all(guns.map(async (g) => (files[g.id] = await loadWeapon(g.id))));
});

function setup(id: string) {
  const scene = new THREE.Scene(), holder = new THREE.Group(), whole = new THREE.Group();
  whole.scale.setScalar(0.9);
  holder.position.set(0.1, 1.4, -0.3);
  holder.add(whole);
  scene.add(holder);
  const gun = new CharGun(WEAPON_BY_ID[id], undefined, whole);
  const drops: THREE.Object3D[] = [];
  gun.drop = (p) => drops.push(p);
  return { scene, holder, whole, gun, drops };
}
const same = (a: GunHands, b: GunHands, id: string) => {
  for (const k of ['left', 'right'] as const) {
    expect(a[k]!.p.distanceTo(b[k]!.p), `${id} ${k}`).toBeLessThan(1e-4);
    expect(a[k]!.q.angleTo(b[k]!.q), `${id} ${k}`).toBeLessThan(1e-2);
    a[k]!.c.forEach((v, i) => expect(Math.abs(v - b[k]!.c[i]), `${id} ${k} Finger ${i}`).toBeLessThan(0.5));
  }
};

describe('Waffen der Figuren', () => {
  it('Nachladen: Teile nur währenddessen sichtbar, genau ein altes Magazin fällt, Hände kommen zurück', () => {
    for (const w of guns) {
      const { holder, whole, gun, drops, scene } = setup(w.id);
      const rest = gun.update(0.016, null, false, true);
      expect([gun.split, whole.visible], w.id).toEqual([false, true]);
      let moved = 0, onlyParts = true;
      for (let i = 0; i <= 200; i++) {
        const h = gun.update(reloadSeconds(w, true, w.magSize) / 200, { r: i / 200, empty: true, n: w.magSize }, false, true);
        moved = Math.max(moved, h.left!.p.distanceTo(rest.left!.p));
        onlyParts &&= !whole.visible && holder.children[1].visible;
      }
      expect(onlyParts, w.id).toBe(true);
      expect(moved, w.id).toBeGreaterThan(0.08);
      const shells = w.category === 'shotgun';
      // Revolver: sechs Hülsen; Schrotflinten verlieren nichts
      expect(drops.length, w.id).toBe(w.id === 'magnum' ? 6 : shells ? 0 : 1);
      for (const d of drops) expect(d.parent, w.id).toBe(scene);
      // weich zurück in die Ruhehaltung
      for (let i = 0; i < 14; i++) gun.update(0.016, null, false, true);
      same(gun.update(0.016, null, false, true), rest, w.id);
      expect([whole.visible, holder.children[1].visible], w.id).toEqual([true, false]);
    }
  });

  it('nicht im Bild: es wird nichts gebaut und nichts fallen gelassen', () => {
    const { gun, drops, whole } = setup('ak');
    for (let i = 0; i <= 50; i++) gun.update(0.05, { r: i / 50, empty: true, n: 30 }, false, false);
    expect([gun.split, drops.length, whole.visible]).toEqual([false, 0, true]);
  });

  it('wer mitten im Nachladen auftaucht, lässt kein Magazin mehr fallen, wenn es schon weg ist', () => {
    const { gun, drops } = setup('m4');
    for (let i = 60; i <= 100; i++) gun.update(0.03, { r: i / 100, empty: true, n: 30 }, false, true);
    expect(drops.length).toBe(0);
  });

  it('springt der Fortschritt kurz zurück, fällt trotzdem nur ein Magazin; ein neues Nachladen wirft wieder eins ab', () => {
    const { gun, drops } = setup('ak');
    const go = () => {
      for (let i = 0; i <= 100; i++) gun.update(0.03, { r: Math.max(0, i / 100 - (i % 3 === 2 ? 0.04 : 0)), empty: true, n: 30 }, false, true);
    };
    go();
    expect(drops.length).toBe(1);
    go();
    expect(drops.length).toBe(2);
  });

  it('Repetieren von Hand nach dem Schuss: rechte Hand am Verschluss, bei der Pumpflinte die linke', () => {
    for (const [id, side] of [['awm', 'right'], ['scout', 'right'], ['breacher', 'left']] as const) {
      const { gun, whole } = setup(id);
      const rest = gun.update(0.016, null, false, true);
      let far = 0;
      const n = Math.ceil(WEAPON_BY_ID[id].fireInterval / 0.016) + 1;
      for (let i = 0; i < n; i++) far = Math.max(far, gun.update(0.016, null, i === 0, true)[side]!.p.distanceTo(rest[side]!.p));
      expect(far, id).toBeGreaterThan(0.04);
      // weich zurück in die Ruhehaltung
      for (let i = 0; i < 14; i++) gun.update(0.016, null, false, true);
      same(gun.update(0.016, null, false, true), rest, id);
      expect(whole.visible, id).toBe(true);
    }
    const { gun, whole } = setup('ak');
    gun.update(0.016, null, true, true);
    expect([gun.split, whole.visible]).toEqual([false, true]);
  });
});

describe('Lose Teile', () => {
  it('fallen auf den Boden, liegen flach und verschwinden', () => {
    const scene = new THREE.Scene(), L = new LooseParts(), o = new THREE.Group();
    o.position.y = 3;
    scene.add(o);
    L.add(o, new THREE.Vector3(0.3, 0, 0), 2, 5);
    for (let i = 0; i < 180; i++) {
      L.update(1 / 60);
      expect(o.position.y).toBeGreaterThan(2);
    }
    expect(o.position.y).toBeLessThan(2.05);
    expect(Math.abs(new THREE.Vector3(1, 0, 0).applyQuaternion(o.quaternion).y)).toBeGreaterThan(0.99);
    for (let i = 0; i < 150; i++) L.update(1 / 60);
    expect([L.count, o.parent]).toEqual([0, null]);
  });

  it('die Anzahl ist begrenzt, das älteste geht zuerst', () => {
    const scene = new THREE.Scene(), L = new LooseParts();
    const all = Array.from({ length: LOOSE_MAX + 3 }, () => new THREE.Group());
    for (const o of all) (scene.add(o), L.add(o, new THREE.Vector3(), 0, 5));
    expect(L.count).toBe(LOOSE_MAX);
    expect(all.map((o) => !!o.parent).indexOf(true)).toBe(3);
    L.clear();
    expect(scene.children).toHaveLength(0);
  });
});
