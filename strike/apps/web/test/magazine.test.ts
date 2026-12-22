import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { WEAPONS, WEAPON_BY_ID } from '@strike/shared';
import { MAGS, MagRig, RELOAD, cyclePose, reloadPose, shellTimes } from '../src/game/render/magazine';
import { joinParts } from '../src/game/render/weaponModels';
import { GRIPS } from '../src/game/render/grips.gen';

/** Modell ohne Texturen (Node hat keinen Bild-Lader) */
async function load(id: string): Promise<THREE.Group> {
  const j = JSON.parse(fs.readFileSync(path.resolve(__dirname, `../public/assets/weapons/${id}.gltf.json`), 'utf8'));
  const bin = Buffer.from(j.buffers[0].uri.split(',')[1], 'base64');
  delete j.buffers[0].uri;
  for (const k of ['images', 'textures', 'samplers', 'materials']) delete j[k];
  for (const m of j.meshes) for (const p of m.primitives) delete p.material;
  let js = Buffer.from(JSON.stringify(j));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 32)]);
  const b = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const u32 = (...v: number[]) => Buffer.from(new Uint32Array(v).buffer);
  const glb = Buffer.concat([u32(0x46546c67, 2, 28 + js.length + b.length, js.length, 0x4e4f534a), js, u32(b.length, 0x004e4942), b]);
  const g = await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length) as ArrayBuffer, '');
  const w = new THREE.Group();
  g.scene.scale.setScalar(WEAPON_BY_ID[id].visual.length);
  w.add(g.scene);
  w.userData.glb = true;
  return w;
}
/** Lage aller Punkte eines Teils */
function points(w: THREE.Object3D, name: string) {
  w.updateMatrixWorld(true);
  const o = w.getObjectByName(name) as THREE.Mesh;
  const P = o.geometry.getAttribute('position'), I = o.geometry.index!;
  return Array.from({ length: Math.ceil(I.count / 60) }, (_, i) => new THREE.Vector3().fromBufferAttribute(P, I.getX(i * 60)).applyMatrix4(o.matrixWorld));
}
const shift = (a: THREE.Vector3[], b: THREE.Vector3[]) => Math.max(...a.map((p, i) => p.distanceTo(b[i])));

const guns = WEAPONS.filter((w) => w.magSize > 0 && w.reloadTime > 0 && w.id !== 'magnum');

describe('Magazinwechsel: Ablauf', () => {
  it('jede Schusswaffe außer dem Revolver hat einen Ablauf und passende Handhaltungen', () => {
    for (const w of guns) {
      expect(MAGS[w.id], w.id).toBeTruthy();
      expect(GRIPS[w.id].m, w.id).toBeTruthy();
      // Durchladen von Hand braucht eine Haltung am Hebel
      const s = MAGS[w.id];
      if (s.kind === 'mag' && s.travel) expect(GRIPS[w.id].b, w.id).toBeTruthy();
    }
  });

  it('beginnt und endet in Ruhe; Magazin raus, Pause, neues Magazin, eingerastet zum Ton', () => {
    for (const w of guns) {
      for (const empty of [true, false]) {
        for (const r of [-1, 1]) {
          const p = reloadPose(w.id, r, empty, 3);
          for (const v of [p.tilt, p.toMag, p.toBolt, p.pull, p.away, p.bolt]) expect(v, `${w.id} ${r}`).toBeCloseTo(0, 6);
        }
        const s = MAGS[w.id];
        if (s.kind === 'shells') continue;
        const E = RELOAD[s.kind];
        const order = Array.from({ length: 101 }, (_, i) => reloadPose(w.id, i / 100, empty).mag);
        expect(order.filter((m, i) => m !== order[i - 1]), w.id).toEqual(['old', 'none', 'new']);
        expect(reloadPose(w.id, E.in, empty)).toMatchObject({ mag: 'new', pull: 0, away: 0 });
        expect(reloadPose(w.id, E.in - 0.06, empty).pull).toBe(1);
      }
    }
  });

  it('durchgeladen wird nur nach dem letzten Schuss', () => {
    for (const w of guns) {
      const most = (empty: boolean) => Math.max(...Array.from({ length: 200 }, (_, i) => reloadPose(w.id, i / 200, empty, 2).bolt));
      expect(most(false), w.id).toBe(0);
      if (MAGS[w.id].travel) expect(most(true), w.id).toBeGreaterThan(0.95);
    }
  });

  it('Schrotflinten: eine Bewegung je Patrone, die letzte immer zum gleichen Zeitpunkt', () => {
    for (const id of ['breacher', 'tempest']) {
      for (let n = 1; n <= WEAPON_BY_ID[id].magSize; n++) {
        const t = shellTimes(n);
        expect(t).toHaveLength(n);
        expect(t[0]).toBeGreaterThan(0);
        expect(t[n - 1]).toBeCloseTo(RELOAD.shells.in, 6);
        let pushed = 0, was = -1;
        for (let r = 0; r <= 1; r += 0.0005) {
          const s = reloadPose(id, r, true, n).shell;
          if (was > 0.9 && s < 0) pushed++;
          was = s;
        }
        expect(pushed, `${id} ${n}`).toBe(n);
      }
    }
  });

  it('Repetieren ist vor dem nächsten möglichen Schuss fertig', () => {
    for (const id of ['awm', 'scout', 'breacher']) {
      const c = cyclePose(MAGS[id].manual!, WEAPON_BY_ID[id].fireInterval, WEAPON_BY_ID[id].fireInterval);
      expect([c.hand, c.lift, c.back]).toEqual([0, 0, 0]);
    }
  });
});

describe('Magazinwechsel: Modelle', () => {
  const W: Record<string, THREE.Group> = {};
  beforeAll(async () => {
    await Promise.all(guns.map(async (g) => (W[g.id] = await load(g.id))));
  });

  it('die beweglichen Teile sind eigene Knoten; Magazin kommt heraus und sitzt danach wieder genau an seinem Platz', () => {
    for (const g of guns) {
      const w = W[g.id], s = MAGS[g.id];
      const part = ['bolt', 'slide', 'pump'].find((n) => w.getObjectByName(n));
      expect(!!part, g.id).toBe(!!s.travel);
      const own = s.kind !== 'shells' && !s.box;
      if (own) expect(w.getObjectByName('mag'), g.id).toBeTruthy();
      const rest = own ? points(w, 'mag') : null, bolt = part ? points(w, part) : null;
      const rig = MagRig.of(w, g)!;
      const at = (r: number, mag = 0) => rig.update(9, mag, 90, g.magSize, r);
      at(-1, 5);
      if (rest) expect(shift(rest, points(w, 'mag')), g.id).toBeLessThan(1e-5);
      if (bolt) expect(shift(bolt, points(w, part!)), g.id).toBeLessThan(1e-5);
      if (s.kind !== 'shells') {
        const E = RELOAD[s.kind];
        at(E.in - 0.06);
        const v = new THREE.Vector3().setFromMatrixPosition(rig.magDelta);
        expect(v.length(), g.id).toBeGreaterThan(0.03);
        if (rest) expect(Math.min(...points(w, 'mag').map((p, i) => rest[i].y - p.y)), g.id).toBeGreaterThan(0.01);
        at(E.in);
        if (rest) expect(shift(rest, points(w, 'mag')), g.id).toBeLessThan(1e-5);
      }
      at(1);
      if (bolt) expect(shift(bolt, points(w, part!)), g.id).toBeLessThan(1e-5);
    }
  });

  it('Pistole: Schlitten bleibt nach dem letzten Schuss offen und schnellt beim Nachladen vor', async () => {
    const g = WEAPON_BY_ID.p9, w = await load('p9');
    const rest = points(w, 'slide');
    const rig = MagRig.of(w, g)!;
    rig.onShot();
    rig.update(0.5, 0, 30, 15, -1);
    expect(shift(rest, points(w, 'slide'))).toBeCloseTo(MAGS.p9.travel!, 4);
    rig.update(0.01, 0, 30, 15, RELOAD.pistol.bolt + 0.02);
    expect(shift(rest, points(w, 'slide'))).toBeLessThan(1e-5);
  });

  it('Figuren: Teile werden wieder ein Mesh, kein Dreieck geht verloren', async () => {
    for (const id of ['ak', 'p9', 'marksman', 'scout']) {
      const w = await load(id);
      const list = () => {
        const m: THREE.Mesh[] = [];
        w.traverse((o) => (o as THREE.Mesh).isMesh && m.push(o as THREE.Mesh));
        return m;
      };
      // im Spiel teilen sich alle Teile ein Material
      const mat = new THREE.MeshBasicMaterial();
      for (const m of list()) m.material = mat;
      const before = list(), n = before.reduce((s, m) => s + m.geometry.index!.count, 0);
      joinParts(w);
      expect(list().length).toBeLessThan(before.length);
      expect(list().length).toBe(id === 'scout' ? 2 : 1);
      expect(list().reduce((s, m) => s + m.geometry.index!.count, 0)).toBe(n);
    }
  });

  it('Ersatzmodell bekommt keine Mechanik', () => {
    expect(MagRig.of(new THREE.Group(), WEAPON_BY_ID.ak)).toBeNull();
  });
});
